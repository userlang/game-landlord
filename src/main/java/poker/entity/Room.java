package poker.entity;

import poker.enums.RoomStatus;
import poker.enums.RoomType;

import java.util.ArrayList;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentSkipListMap;

/**
 * 房间信息
 */
public class Room {

    private int id;//房间的id
    private String roomOwner;//创建房间的人
    private RoomStatus roomStatus;//房间状态        空闲|等待|开始
    private RoomType roomType;//房间类型          人机对战|玩家对战

    private Map<Integer,ClientSide> clientSideMap;//客户端对象

    private LinkedList<ClientSide> clientSideList;//顺序存储客户端对象

    private int landlordId=-1;//地主唯一标识，表示当前房间的地主

    private List<Poker> landlordPokers;//用于存储地主手中的三张牌

    private PokerRule lastPokerRule;//上次出牌的扑克牌组合类型;

    private int lastSellClient=-1;//上一次出牌组合的客户端id

    private int currentSellClient=-1;//当前出牌的客户端

    private int difficultyCoefficient;//难度系数，表示当期房间的难度

    private long lastFlushTime;//上一次刷新时间，表示房间状态最后一次刷新时间

    private long createTime;//创建时间

    private int firstSellClient;//第一个出牌的客户端

    /** 观战者列表  观战？ */
    private List<ClientSide> watcherList = new ArrayList<>(5);

    private int scoreRate=1;//得分倍数

    private int baseScore=3;//房间的基础得分

    //初始化得分倍数
    public void initScoreRate(){
        scoreRate=1;
    }
    //增加倍率
    public void increaseRate(){
        scoreRate=scoreRate*2;
    }
    ///////////////////////////////////////////////////


    public Room(int id) {

            this.id = id;
            this.clientSideMap = new ConcurrentSkipListMap<>();
            this.clientSideList = new LinkedList<>();
            this.roomStatus = RoomStatus.WAIT;
            this.createTime = System.currentTimeMillis();

    }

//    public Room(  ) {
//
//    }

    public int getId() {
        return id;
    }

    public void setId(int id) {
        this.id = id;
    }

    public String getRoomOwner() {
        return roomOwner;
    }

    public void setRoomOwner(String roomOwner) {
        this.roomOwner = roomOwner;
    }

    public RoomStatus getRoomStatus() {
        return roomStatus;
    }

    public void setRoomStatus(RoomStatus roomStatus) {
        this.roomStatus = roomStatus;
    }

    public RoomType getRoomType() {
        return roomType;
    }

    public void setRoomType(RoomType roomType) {
        this.roomType = roomType;
    }

    public Map<Integer, ClientSide> getClientSideMap() {
        return clientSideMap;
    }

    public void setClientSideMap(Map<Integer, ClientSide> clientSideMap) {
        this.clientSideMap = clientSideMap;
    }

    public LinkedList<ClientSide> getClientSideList() {
        return clientSideList;
    }

    public void setClientSideList(LinkedList<ClientSide> clientSideList) {
        this.clientSideList = clientSideList;
    }

    public int getLandlordId() {
        return landlordId;
    }

    public void setLandlordId(int landlordId) {
        this.landlordId = landlordId;
    }

    public List<Poker> getLandlordPokers() {
        return landlordPokers;
    }

    public void setLandlordPokers(List<Poker> landlordPokers) {
        this.landlordPokers = landlordPokers;
    }


    public int getLastSellClient() {
        return lastSellClient;
    }

    public void setLastSellClient(int lastSellClient) {
        this.lastSellClient = lastSellClient;
    }

    public int getCurrentSellClient() {
        return currentSellClient;
    }

    public void setCurrentSellClient(int currentSellClient) {
        this.currentSellClient = currentSellClient;
    }

    public int getDifficultyCoefficient() {
        return difficultyCoefficient;
    }

    public void setDifficultyCoefficient(int difficultyCoefficient) {
        this.difficultyCoefficient = difficultyCoefficient;
    }

    public long getLastFlushTime() {
        return lastFlushTime;
    }

    public void setLastFlushTime(long lastFlushTime) {
        this.lastFlushTime = lastFlushTime;
    }

    public long getCreateTime() {
        return createTime;
    }

    public void setCreateTime(long createTime) {
        this.createTime = createTime;
    }

    public int getFirstSellClient() {
        return firstSellClient;
    }

    public void setFirstSellClient(int firstSellClient) {
        this.firstSellClient = firstSellClient;
    }

    public List<ClientSide> getWatcherList() {
        return watcherList;
    }

    public void setWatcherList(List<ClientSide> watcherList) {
        this.watcherList = watcherList;
    }

    public int getScoreRate() {
        return scoreRate;
    }

    public void setScoreRate(int scoreRate) {
        this.scoreRate = scoreRate;
    }

    public int getBaseScore() {
        return baseScore;
    }

    public void setBaseScore(int baseScore) {
        this.baseScore = baseScore;
    }

    public PokerRule getLastPokerRule() {
        return lastPokerRule;
    }

    public void setLastPokerRule(PokerRule lastPokerRule) {
        this.lastPokerRule = lastPokerRule;
    }
}
