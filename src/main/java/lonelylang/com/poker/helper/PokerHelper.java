package lonelylang.com.poker.helper;

import lonelylang.com.poker.entity.Poker;
import lonelylang.com.poker.enums.PokerPanel;
import lonelylang.com.poker.entity.PokerRule;
import lonelylang.com.poker.enums.PokerType;
import lonelylang.com.poker.enums.RuleType;

import java.util.*;

public class PokerHelper {

    //扑克牌的总数
    private static List<Poker> pokers54=new ArrayList<>(54);

    //初始化扑克牌
      static  {
         PokerPanel[] panels = PokerPanel.values();
         PokerType[] types = PokerType.values();
        for (PokerPanel panel : panels) {
            if(panel==PokerPanel.PANEL_SMALL_KING){
                pokers54.add(new Poker(PokerPanel.PANEL_SMALL_KING,PokerType.KING));
                continue;
            }
            if(panel==PokerPanel.PANEL_BIG_KING){
                pokers54.add(new Poker(PokerPanel.PANEL_BIG_KING,PokerType.KING));
                continue;
            }
            for (PokerType type:types){
                if(type==PokerType.KING){
                    continue;
                }
                pokers54.add(new Poker(panel,type));

            }

        }

    }

    //洗牌
    public static  void shuffle(List<Poker> pokers){
        Collections.shuffle(pokers);
    }
    //发牌
    public static List<List<Poker>> distributePoker(){
        // 洗牌前先复制一份：静态 pokers54 会被多个房间并发 shuffle/读取，
        // 直接洗共享列表会导致两家拿到同一副牌（重复牌）。
        List<Poker> deck = new ArrayList<>(pokers54);
        shuffle(deck);
        List<List<Poker>> result=new ArrayList<>(4);
        List<Poker> list1=new ArrayList<>();
        List<Poker> list2=new ArrayList<>();
        List<Poker> list3=new ArrayList<>();
        List<Poker> list4=new ArrayList<>();
        for (int i=0;i<deck.size();i++){

            if(i<=2){
                list4.add(deck.get(i));
                continue;
            }
            if(i%3==0){
                list1.add(deck.get(i));
            }else if(i%3==1){
                list2.add(deck.get(i));
            }else if(i%3==2){
                list3.add(deck.get(i));
            }
        }
        sort(list1);
        result.add(list1);
        sort(list2);
        result.add(list2);
        sort(list3);
        result.add(list3);
        sort(list4);
        result.add(list4);

        for (List<Poker> list: result){
            System.out.println("玩家:");
            for (Poker poker:list){
                System.out.print(poker.getPokerPanel().getName()+"\t"+poker.getPokerType().getName());
            }

        }

        return result;

    }

    //排序
    public static  void sort(List<Poker> pokers){
        Collections.sort(pokers);
    }
    //打印
    public static void  print(List<Poker> pokers){

        for(Poker item:pokers ){
            System.out.print(item.getPokerType().getName()+" "+item.getPokerPanel().getName()+" \t ");
        }

    }

    public static void main(String[] args) {
                //1、初始化牌 ✅
                // init();
                //2、洗牌    ✅
                 shuffle(pokers54);
                //3、发牌    ✅
            List<List<Poker>> lists = distributePoker();
            int i=1;
             for(List<Poker> player:lists){

                    System.out.println("玩家"+i);
                    //4、排序    ✅
                    sort(player);
                    //打印   ✅
                    print(player);
                    i++;
                    System.out.println("");

             }

                //5、叫地主(需要监听到游戏开始的时候)

                //打牌

                //结束



    }

    /**
     * 获取选中扑克牌的索引
     * @param selects
     * @param pokers
     * @return
     */
    public static int[] getSelectPokersIndexs(List<String> selects, List<Poker> pokers){

        List<Poker> copyList=new ArrayList<>(pokers.size());
        copyList.addAll(pokers);
        int[] selectIndex=new int[selects.size()];//这里记录的事pokers的位置哦

        boolean isTarget=false;//是否包含
        //遍历出来的数组
        for (int i =0;i< selects.size();i++){

            //找出手中匹配的牌
            for (int j=0;j<copyList.size();j++){
                  Poker poker = copyList.get(j);
                if(null==poker){
                    continue;
                }
                String pk=poker.getPokerType().getId()+"-"+poker.getPokerPanel().getId();
                if(selects.get(i).equals(pk)){
                    isTarget=true;
                    selectIndex[i]=j;
                    copyList.set(j,null);
                    break;

                }
            }
            if(!isTarget){
                //只要有一个不包含
                return  null;
            }
        }
             Arrays.sort(selectIndex);

           return selectIndex;
    }

    /**
     * 根据索引获取扑克牌
     * @param selectIndex
     * @param pokers
     * @return
     */
    public static List<Poker> getPokersByIndex(int[] selectIndex,List<Poker> pokers){
        List<Poker> selectPokers=new ArrayList<>();
        for (int i=0;i<selectIndex.length;i++){
            selectPokers.add(pokers.get(selectIndex[i]));

        }
        sort(selectPokers);
        return selectPokers;
    }

    /**
     * 检查索引的合法性
     * @param selectIndex
     * @param pokers
     * @return
     */
    public static boolean checkPokersIndex(int[] selectIndex,List<Poker> pokers){

        for (int i=0;i<selectIndex.length;i++){
            if(selectIndex[i]<0 || selectIndex[i]>pokers.size()){
                return false;
            }
        }
        return true;
    }


    /**
     * 验证扑克牌类型
     * @param pokers
     * @return
     */
    public static PokerRule checkPokerType(List<Poker> pokers){
        if(null==pokers||pokers.isEmpty()){
            //非合法
            return new PokerRule(RuleType.ILLEGAL,null,-1);
        }
        //排序扑克牌
        sort(pokers);

        //创建对应扑克牌的相关索引
        int[] pokers_index=new int[20];// 3, 4 , 5 , 6 , 7 , 8 ,9,10,11,12,13,14,15,16,17
                                //                             J  Q  K  A  2 小王 大王
        for (int i=0;i<pokers.size();i++){//把所有牌都按照该牌的面板数字大小，存储到对应的数组中，
             int poker_Id = pokers.get(i).getPokerPanel().getId();
            pokers_index[poker_Id]++;
        }
        int startIndex=-1;//开始索引
        int endIndex=-1;//结束索引
        int  count=0;//计算数量

        int singleCount=0;//单张扑克牌的数量
        int doubleCount=0;//对子扑克牌的数量
        int threeCount=0;//三张牌的数量
        int threeStartIndex=-1;//三张牌开始位置
        int threeEndIndex=-1;//三张牌结束位置
        int fourCount=0;//四张牌数量
        int fourStartIndex=-1;//四张牌开始索引
        int fourEndIndex=-1;//四张牌结束索引

        //组装牌型
        for (int i = 0; i <pokers_index.length ; i++) {
             int pokers_index1 = pokers_index[i];
             if(pokers_index1==0){
                 //如果该扑克牌没有出现
                 continue;
             }
             if(startIndex==-1){//如果是第一次 赋予开始索引
                 startIndex=i;
             }

             endIndex=i;//结束索引每次都更新
             count++;//扑克牌增加


             if(pokers_index1==1){
                 //出现1次
                singleCount++;
             }else if (pokers_index1==2){
                 //出现2次
                doubleCount++;
             }else if (pokers_index1==3){
                 if(threeStartIndex==-1){
                     threeStartIndex=i;
                 }
                 threeEndIndex=i;
                 //出现3次
                threeCount++;
             }else if(pokers_index1==4){
                 if(fourStartIndex==-1){
                     fourStartIndex=i;
                 }
                 fourEndIndex=i;
                 //出现4次
                fourCount++;
             }

        }

        //////////////////////////////判断牌型 17种
        //炸弹   1种
        if(fourCount==1&&singleCount==doubleCount&&singleCount==threeCount&&singleCount==0){
            //炸弹
            return new PokerRule(RuleType.BOMB,pokers,startIndex);
        }
        //王炸  2种
        if(singleCount==2&&startIndex==PokerPanel.PANEL_SMALL_KING.getId()&&endIndex==PokerPanel.PANEL_BIG_KING.getId()){
            return  new PokerRule(RuleType.KING_BOMB,pokers,PokerPanel.PANEL_SMALL_KING.getId());
        }

        //判断只有一张扑克的时候
        if(startIndex==endIndex){
            if(singleCount==1){//单牌   三种
                return  new PokerRule(RuleType.SINGLE,pokers,startIndex);
            }else if (doubleCount==1){//对子  四种
                return  new PokerRule(RuleType.DOUBLE,pokers,startIndex);
            }else if(threeCount==1){//三张牌  五种
                return  new PokerRule(RuleType.THREE,pokers,startIndex);
            }
        }

        //endIndex-startIndex==count-1 能判断出是连续的牌， 并且小于2 因为2 不能连续
        ////用于判断  单顺子  双顺子  三顺子  四顺子
        if(endIndex-startIndex==count-1&&endIndex<PokerPanel.PANEL_15.getId()){
            //如果只出现一次        单顺子   必须>4五张起步  第六种
            if(pokers_index[startIndex]==1&&singleCount>4&&doubleCount+threeCount+fourCount==0){
                return new PokerRule(RuleType.SINGLE_STRAIGHT,pokers,endIndex);
            }
            //如果只出现二次        双顺子   必须>2三双起步  第七种
            if(pokers_index[startIndex]==2&&doubleCount>2&&singleCount+threeCount+fourCount==0){
                return new PokerRule(RuleType.SINGLE_STRAIGHT,pokers,endIndex);
            }
            //如果只出现三次        三顺子   必须大于1   2套起步  第八种
            if(pokers_index[startIndex]==3&&threeCount>1&&doubleCount+singleCount+fourCount==0){
                return new PokerRule(RuleType.SINGLE_STRAIGHT,pokers,endIndex);
            }
            //如果只出现四次        四顺子   必须大于1   2套起步  第九种
            if(pokers_index[startIndex]==4&&fourCount>1&&doubleCount+threeCount+singleCount==0){
                return new PokerRule(RuleType.SINGLE_STRAIGHT,pokers,endIndex);
            }

        }

        //处理剩下的 三牌相关   三带单  ， 三带双，  飞机带单，  飞机带双
        if(threeCount!=0){
            //如果单牌和三牌的数量相等，  并且 双排 四牌的数量是0 进入下面逻辑
            if(singleCount!=0&&singleCount==threeCount&&doubleCount==0&&fourCount==0){
                    if(threeCount==1){
                        return new PokerRule(RuleType.THREE_ZONES_SINGLE,pokers,threeEndIndex);

                    }
                    if(threeEndIndex-threeStartIndex+1==threeCount&&threeEndIndex<PokerPanel.PANEL_15.getId()){
                        return new PokerRule(RuleType.THREE_STRAIGHT_WITH_SINGLE,pokers,threeEndIndex);
                    }


            }else if(doubleCount!=0&&doubleCount==threeCount&&singleCount==0&&fourCount==0){
                if(threeCount==1){
                    return new PokerRule(RuleType.THREE_ZONES_DOUBLE,pokers,threeEndIndex);

                }
                if(threeEndIndex-threeStartIndex+1==threeCount&&threeEndIndex<PokerPanel.PANEL_15.getId()){
                    return new PokerRule(RuleType.THREE_STRAIGHT_WITH_DOUBLE,pokers,threeEndIndex);
                }
            }else if(singleCount+doubleCount*2==threeCount&&fourCount==0){
                return new PokerRule(RuleType.THREE_STRAIGHT_WITH_SINGLE,pokers,threeEndIndex);
            }

        }

        //处理剩下的 四牌相关   四带单  ， 四带双，  四顺带单，  四顺带双
        if(fourCount!=0){
            if(singleCount!=0&&singleCount==fourCount*2&&doubleCount==0&&threeCount==0){
                if(fourCount==1){
                    return new PokerRule(RuleType.FOUR_ZONES_SINGLE,pokers,fourEndIndex);
                }
                if(fourEndIndex-fourStartIndex+1==fourCount&&fourEndIndex<PokerPanel.PANEL_15.getId()){
                    return new PokerRule(RuleType.FOUR_STRAIGHT_WITH_SINGLE,pokers,fourEndIndex);
                }

            }else if(doubleCount!=0&&singleCount==fourCount*2&&singleCount==0&&threeCount==0){
                if(fourCount==1){
                    return new PokerRule(RuleType.FOUR_ZONES_DOUBLE,pokers,fourEndIndex);
                }
                if(fourEndIndex-fourStartIndex+1==fourCount&&fourEndIndex<PokerPanel.PANEL_15.getId()){
                    return new PokerRule(RuleType.FOUR_STRAIGHT_WITH_DOUBLE,pokers,fourEndIndex);
                }

            }
        }

        return new PokerRule(RuleType.ILLEGAL,null,-1);
    }

    /**
     * 解析分数
     * @param ruleType
     * @param leve
     * @return
     */
    public static int parseScore(RuleType ruleType,int leve){

        if(ruleType==RuleType.BOMB){

            return leve*4+999;
        }else if(ruleType==RuleType.KING_BOMB){
            return Integer.MAX_VALUE;
        }else if(ruleType==RuleType.SINGLE||
                ruleType==RuleType.DOUBLE||
                ruleType==RuleType.THREE){
            return leve;
        }else if(ruleType==RuleType.DOUBLE_STRAIGHT||
                ruleType==RuleType.THREE_STRAIGHT||
                ruleType==RuleType.FOUR_STRAIGHT){
            return leve;

        }else if(ruleType==RuleType.THREE_ZONES_SINGLE||
                ruleType==RuleType.THREE_ZONES_DOUBLE||
                ruleType==RuleType.THREE_STRAIGHT_WITH_SINGLE||
                ruleType==RuleType.THREE_STRAIGHT_WITH_DOUBLE){
            return leve;

        }else if(ruleType==RuleType.FOUR_ZONES_SINGLE||
                ruleType==RuleType.FOUR_ZONES_DOUBLE||
                ruleType==RuleType.FOUR_STRAIGHT_WITH_SINGLE||
                ruleType==RuleType.FOUR_STRAIGHT_WITH_DOUBLE){
            return leve;
        }

        return -1;

    }



}
