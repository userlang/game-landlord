package lonelylang.com.poker.entity;


import io.netty.channel.Channel;
import lonelylang.com.poker.enums.ClientStatus;

import java.util.List;

/**
 * 客户端对象
 */
public class ClientSide {

    private int id;//客户端id

    private int roomId;//玩家房间Id
    private int  score;//玩家得分
    private int scoreInc;//玩家得分变化值
    private int round;//回合数
    private String nickname;//昵称

    private int shoutScore=-1;//喊话分数
    private List<Poker> pokers;//扑克牌列表

    private ClientStatus status;//玩家状态

    private int role; //玩家角色       1玩家 2机器人

    private int type; //玩家类型       1地主 2农民工

    private ClientSide next;    //  下一个玩家

    private ClientSide pre;     //上一个玩家

    private transient Channel channel;//与玩家相关的通道

    private String version;//版本信息

    public  ClientSide(){

    }
    public  ClientSide(int id,ClientStatus status,Channel channel){
        this.id=id;
        this.status=status;
        this.channel=channel;
    }
    //初始化玩家属性
    public void init(){

        roomId=0;
        pokers=null;
        this.status=ClientStatus.TO_CHOOSE;//等待选择
        type=-1;//地主或者农民工
        next=null;
        pre=null;
        score=0;

    }
    //重置喊分数
    public void clearShoutScore(){
        this.shoutScore=-1;
    }

    //重置回合数
    public void resetRound(){
        round=0;
    }

    //获取回合数
    public int getRound() {
        return round;
    }


    //添加回合数
    public void addRound() {
        this.round+=1;
    }

    //增加分数
    public void addScore(int score){
        this.score+=score;
        this.scoreInc=score;
    }
    ///////////////////////////////////////////////////////////////


    public int getId() {
        return id;
    }

    public void setId(int id) {
        this.id = id;
    }

    public int getRoomId() {
        return roomId;
    }

    public void setRoomId(int roomId) {
        this.roomId = roomId;
    }

    public int getScore() {
        return score;
    }

    public void setScore(int score) {
        this.score = score;
    }

    public int getScoreInc() {
        return scoreInc;
    }

    public void setScoreInc(int scoreInc) {
        this.scoreInc = scoreInc;
    }

    public void setRound(int round) {
        this.round = round;
    }

    public String getNickname() {
        return nickname;
    }

    public void setNickname(String nickname) {
        this.nickname = nickname;
    }

    public List<Poker> getPokers() {
        return pokers;
    }

    @Override
    public String toString() {
        return "ClientSide{" +
                "id=" + id +
                ", roomId=" + roomId +
                ", score=" + score +
                ", scoreInc=" + scoreInc +
                ", round=" + round +
                ", nickname='" + nickname + '\'' +
                ", shoutScore=" + shoutScore +
                ", pokers=" + pokers +
                ", status=" + status +
                ", role=" + role +
                ", type=" + type +
                ", next=" + next +
                ", pre=" + pre +
                ", channel=" + channel +
                ", version='" + version + '\'' +
                '}';
    }

    public void setPokers(List<Poker> pokers) {
        this.pokers = pokers;
    }

    public ClientStatus getStatus() {
        return status;
    }

    public void setStatus(ClientStatus status) {
        this.status = status;
    }

    public int getRole() {
        return role;
    }

    public void setRole(int role) {
        this.role = role;
    }

    public int getType() {
        return type;
    }

    public void setType(int type) {
        this.type = type;
    }

    public ClientSide getNext() {
        return next;
    }

    public void setNext(ClientSide next) {
        this.next = next;
    }

    public ClientSide getPre() {
        return pre;
    }

    public void setPre(ClientSide pre) {
        this.pre = pre;
    }

    public Channel getChannel() {
        return channel;
    }

    public void setChannel(Channel channel) {
        this.channel = channel;
    }

    public String getVersion() {
        return version;
    }

    public void setVersion(String version) {
        this.version = version;
    }

    public int getShoutScore() {
        return shoutScore;
    }

    public void setShoutScore(int shoutScore) {
        this.shoutScore = shoutScore;
    }
}
